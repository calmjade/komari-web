import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  Badge,
  Button,
  Callout,
  Card,
  Checkbox,
  Dialog,
  Flex,
  Grid,
  Progress,
  Select,
  Separator,
  Tabs,
  Text,
  TextArea,
  TextField,
} from "@radix-ui/themes";
import {
  AlertTriangle,
  CloudUpload,
  Cookie,
  Download,
  HardDrive,
  RefreshCw,
  Settings,
  Trash2,
  XCircle,
} from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { api, errorMessage } from "@/lib/http";

type TaskStatus =
  | "queued"
  | "downloading"
  | "uploading"
  | "completed"
  | "failed"
  | "cancelled";

interface DownloadTask {
  id: string;
  url: string;
  mode: "yt-dlp" | "direct";
  quality: string;
  remote_name: string;
  remote_dir: string;
  max_filesize: string;
  allow_playlist: boolean;
  status: TaskStatus;
  dl_progress: number;
  dl_speed: string;
  ul_progress: number;
  ul_speed: string;
  filename: string;
  file_size: string;
  error_msg: string;
  created_at: string;
  finished_at: string;
}

interface SystemStatus {
  disk_free_bytes: number;
  disk_free_gb: number;
  disk_min_gb: number;
  disk_ok: boolean;
  ytdlp_version: string;
  deno_version: string;
  ffmpeg_version: string;
  aria2_version: string;
  rclone_version: string;
  rclone_remotes: string[];
  rclone_configured: boolean;
  cookies_configured: boolean;
}

const API_BASE = "/api/admin/downloader/api";

function statusColor(
  status: TaskStatus,
): "gray" | "blue" | "indigo" | "green" | "red" | "amber" {
  switch (status) {
    case "queued":
      return "gray";
    case "downloading":
      return "blue";
    case "uploading":
      return "indigo";
    case "completed":
      return "green";
    case "failed":
      return "red";
    case "cancelled":
      return "amber";
  }
}

export default function DownloaderPage() {
  const { t } = useTranslation();
  const [status, setStatus] = React.useState<SystemStatus | null>(null);
  const [tasks, setTasks] = React.useState<DownloadTask[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);

  // New task form
  const [url, setUrl] = React.useState("");
  const [mode, setMode] = React.useState<"yt-dlp" | "direct">("yt-dlp");
  const [quality, setQuality] = React.useState("best_mp4");
  const [maxFilesize, setMaxFilesize] = React.useState("10G");
  const [allowPlaylist, setAllowPlaylist] = React.useState(false);
  const [remoteName, setRemoteName] = React.useState("gdrive");
  const [remoteDir, setRemoteDir] = React.useState("Videos");
  const [submitting, setSubmitting] = React.useState(false);

  // Settings dialog
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [rcloneConf, setRcloneConf] = React.useState("");
  const [savingRclone, setSavingRclone] = React.useState(false);
  const [cookiesTxt, setCookiesTxt] = React.useState("");
  const [savingCookies, setSavingCookies] = React.useState(false);
  const [updatingYtdlp, setUpdatingYtdlp] = React.useState(false);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const fetchAll = React.useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const [sysRes, taskRes] = await Promise.all([
        api.getData<SystemStatus>(`${API_BASE}/system/status`),
        api.getData<DownloadTask[]>(`${API_BASE}/tasks`),
      ]);
      setStatus(sysRes);
      setTasks(taskRes ?? []);
      if (sysRes?.rclone_remotes?.length > 0) {
        setRemoteName((prev) =>
          sysRes.rclone_remotes.includes(prev) ? prev : sysRes.rclone_remotes[0],
        );
      }
    } catch (err) {
      toast.error(errorMessage(err, "Failed to load downloader status"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchAll(false);
  }, [fetchAll]);

  // SSE live updates with fallback polling
  React.useEffect(() => {
    let es: EventSource | null = null;
    let pollTimer: number | undefined;

    const startPolling = () => {
      if (pollTimer !== undefined) return;
      pollTimer = window.setInterval(() => {
        if (!document.hidden) {
          void api
            .getData<DownloadTask[]>(`${API_BASE}/tasks`)
            .then((list) => setTasks(list ?? []))
            .catch(() => {});
        }
      }, 3000);
    };

    try {
      es = new EventSource(`${API_BASE}/events`);
      es.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data);
          if (payload?.type === "tasks" && Array.isArray(payload.tasks)) {
            setTasks(payload.tasks);
          } else if (payload?.type === "task" && payload.task) {
            const updated: DownloadTask = payload.task;
            setTasks((prev) => {
              const idx = prev.findIndex((item) => item.id === updated.id);
              if (idx === -1) return [updated, ...prev];
              const next = prev.slice();
              next[idx] = updated;
              return next;
            });
          } else if (payload?.type === "status" && payload.status) {
            setStatus(payload.status);
          }
        } catch {
          // ignore keepalive/non-json frames
        }
      };
      es.onerror = () => {
        startPolling();
      };
    } catch {
      startPolling();
    }

    return () => {
      es?.close();
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = url.trim();
    if (!trimmed) return;
    setSubmitting(true);
    try {
      const task = await api.postData<DownloadTask>(`${API_BASE}/tasks`, {
        url: trimmed,
        mode,
        quality,
        remote_name: remoteName.trim() || "gdrive",
        remote_dir: remoteDir.trim() || "Videos",
        max_filesize: maxFilesize.trim() || "10G",
        allow_playlist: allowPlaylist,
      });
      setTasks((prev) => [task, ...prev.filter((item) => item.id !== task.id)]);
      setUrl("");
      toast.success(t("downloader.submitted"));
    } catch (err) {
      toast.error(errorMessage(err, "Submit failed"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async (id: string) => {
    try {
      await api.postData(`${API_BASE}/tasks/${encodeURIComponent(id)}/cancel`);
      toast.success(t("downloader.cancelled"));
    } catch (err) {
      toast.error(errorMessage(err, "Cancel failed"));
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deleteData(`${API_BASE}/tasks/${encodeURIComponent(id)}`);
      setTasks((prev) => prev.filter((item) => item.id !== id));
      toast.success(t("downloader.deleted"));
    } catch (err) {
      toast.error(errorMessage(err, "Delete failed"));
    }
  };

  const handleSaveRclone = async () => {
    if (!rcloneConf.trim()) return;
    setSavingRclone(true);
    try {
      const res = await api.postData<SystemStatus>(`${API_BASE}/system/rclone`, {
        content: rcloneConf,
      });
      setStatus(res);
      setRcloneConf("");
      toast.success(t("downloader.rcloneSaved"));
    } catch (err) {
      toast.error(errorMessage(err, "Save failed"));
    } finally {
      setSavingRclone(false);
    }
  };

  const handleClearRclone = async () => {
    setSavingRclone(true);
    try {
      const res = await api.deleteData<SystemStatus>(`${API_BASE}/system/rclone`);
      setStatus(res);
      toast.success(t("downloader.rcloneCleared"));
    } catch (err) {
      toast.error(errorMessage(err, "Clear failed"));
    } finally {
      setSavingRclone(false);
    }
  };

  const handleSaveCookies = async () => {
    if (!cookiesTxt.trim()) return;
    setSavingCookies(true);
    try {
      const res = await api.postData<SystemStatus>(`${API_BASE}/system/cookies`, {
        content: cookiesTxt,
      });
      setStatus(res);
      setCookiesTxt("");
      toast.success(t("downloader.cookiesSaved"));
    } catch (err) {
      toast.error(errorMessage(err, "Save failed"));
    } finally {
      setSavingCookies(false);
    }
  };

  const handleClearCookies = async () => {
    setSavingCookies(true);
    try {
      const res = await api.deleteData<SystemStatus>(`${API_BASE}/system/cookies`);
      setStatus(res);
      toast.success(t("downloader.cookiesCleared"));
    } catch (err) {
      toast.error(errorMessage(err, "Clear failed"));
    } finally {
      setSavingCookies(false);
    }
  };

  const handleUpdateYtdlp = async () => {
    setUpdatingYtdlp(true);
    try {
      const res = await api.postData<{ ytdlp_version: string }>(
        `${API_BASE}/system/update-ytdlp`,
      );
      setStatus((prev) =>
        prev ? { ...prev, ytdlp_version: res.ytdlp_version } : prev,
      );
      toast.success(`${t("downloader.ytdlpUpdated")}: ${res.ytdlp_version}`);
    } catch (err) {
      toast.error(errorMessage(err, "Update failed"));
    } finally {
      setUpdatingYtdlp(false);
    }
  };

  return (
    <div className="km-page km-page-admin-downloader flex flex-col gap-km-block">
      <PageHeader
        title={t("downloader.title")}
        description={t("downloader.subtitle")}
        actions={
          <Flex gap="2" wrap="wrap">
            <Button
              variant="soft"
              onClick={() => void fetchAll(true)}
              disabled={loading || refreshing}
            >
              <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
              {t("downloader.refresh")}
            </Button>
            <Button onClick={() => setSettingsOpen(true)}>
              <Settings size={15} />
              {t("downloader.settings")}
            </Button>
          </Flex>
        }
      />

      {status && !status.disk_ok && (
        <Callout.Root color="red">
          <Callout.Icon>
            <AlertTriangle size={16} />
          </Callout.Icon>
          <Callout.Text>{t("downloader.diskLowWarn")}</Callout.Text>
        </Callout.Root>
      )}

      {status && !status.rclone_configured && (
        <Callout.Root color="amber">
          <Callout.Icon>
            <CloudUpload size={16} />
          </Callout.Icon>
          <Callout.Text>{t("downloader.rcloneMissing")}</Callout.Text>
        </Callout.Root>
      )}

      {/* System Status Summary */}
      <Grid columns={{ initial: "2", md: "4" }} gap="3">
        <Card size="2">
          <Flex align="center" gap="2">
            <HardDrive size={16} />
            <Text size="2" color="gray">
              {t("downloader.diskFree")}
            </Text>
          </Flex>
          <Text size="4" weight="bold" color={status?.disk_ok === false ? "red" : undefined}>
            {status ? `${status.disk_free_gb.toFixed(1)} GiB` : "—"}
          </Text>
        </Card>

        <Card size="2">
          <Flex align="center" gap="2">
            <CloudUpload size={16} />
            <Text size="2" color="gray">
              {t("downloader.rcloneStatus")}
            </Text>
          </Flex>
          <Text size="3" weight="bold">
            {status
              ? status.rclone_configured
                ? t("downloader.rcloneReady", {
                    remotes: status.rclone_remotes.join(", "),
                  })
                : t("downloader.cookiesEmpty")
              : "—"}
          </Text>
        </Card>

        <Card size="2">
          <Flex align="center" gap="2">
            <Download size={16} />
            <Text size="2" color="gray">
              {t("downloader.ytdlpVer")} / {t("downloader.denoVer")}
            </Text>
          </Flex>
          <Text size="2" weight="bold">
            {status ? `${status.ytdlp_version} / ${status.deno_version}` : "—"}
          </Text>
        </Card>

        <Card size="2">
          <Flex align="center" gap="2">
            <Cookie size={16} />
            <Text size="2" color="gray">
              {t("downloader.cookiesStatus")}
            </Text>
          </Flex>
          <Badge color={status?.cookies_configured ? "green" : "gray"} variant="soft">
            {status?.cookies_configured
              ? t("downloader.cookiesReady")
              : t("downloader.cookiesEmpty")}
          </Badge>
        </Card>
      </Grid>

      {/* New Task Card */}
      <Card size="3">
        <form onSubmit={handleSubmit}>
          <Flex direction="column" gap="3">
            <Text size="4" weight="bold">
              {t("downloader.newTask")}
            </Text>

            <div>
              <Text size="2" color="gray" as="div" mb="1">
                {t("downloader.urlLabel")}
              </Text>
              <TextField.Root
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={t("downloader.urlPlaceholder")}
                required
              />
            </div>

            <Grid columns={{ initial: "1", sm: "2", md: "4" }} gap="3">
              <div>
                <Text size="2" color="gray" as="div" mb="1">
                  {t("downloader.modeLabel")}
                </Text>
                <Select.Root
                  value={mode}
                  onValueChange={(v) => setMode(v as "yt-dlp" | "direct")}
                >
                  <Select.Trigger style={{ width: "100%" }} />
                  <Select.Content>
                    <Select.Item value="yt-dlp">
                      {t("downloader.modeYtdlp")}
                    </Select.Item>
                    <Select.Item value="direct">
                      {t("downloader.modeDirect")}
                    </Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>

              <div>
                <Text size="2" color="gray" as="div" mb="1">
                  {t("downloader.qualityLabel")}
                </Text>
                <Select.Root
                  value={quality}
                  onValueChange={setQuality}
                  disabled={mode === "direct"}
                >
                  <Select.Trigger style={{ width: "100%" }} />
                  <Select.Content>
                    <Select.Item value="best_mp4">
                      {t("downloader.qualityBest")}
                    </Select.Item>
                    <Select.Item value="1080p_mp4">
                      {t("downloader.quality1080")}
                    </Select.Item>
                    <Select.Item value="720p_mp4">
                      {t("downloader.quality720")}
                    </Select.Item>
                    <Select.Item value="audio_mp3">
                      {t("downloader.qualityAudio")}
                    </Select.Item>
                  </Select.Content>
                </Select.Root>
              </div>

              <div>
                <Text size="2" color="gray" as="div" mb="1">
                  {t("downloader.remoteLabel")}
                </Text>
                <TextField.Root
                  value={remoteName}
                  onChange={(e) => setRemoteName(e.target.value)}
                  placeholder="gdrive"
                />
              </div>

              <div>
                <Text size="2" color="gray" as="div" mb="1">
                  {t("downloader.dirLabel")}
                </Text>
                <TextField.Root
                  value={remoteDir}
                  onChange={(e) => setRemoteDir(e.target.value)}
                  placeholder="Videos"
                />
              </div>
            </Grid>

            <Flex justify="between" align="center" wrap="wrap" gap="3">
              <Flex align="center" gap="4" wrap="wrap">
                <Flex align="center" gap="2">
                  <Text size="2" color="gray">
                    {t("downloader.maxSizeLabel")}
                  </Text>
                  <TextField.Root
                    value={maxFilesize}
                    onChange={(e) => setMaxFilesize(e.target.value)}
                    style={{ width: 90 }}
                  />
                </Flex>

                {mode === "yt-dlp" && (
                  <Text as="label" size="2">
                    <Flex gap="2" align="center">
                      <Checkbox
                        checked={allowPlaylist}
                        onCheckedChange={(v) => setAllowPlaylist(Boolean(v))}
                      />
                      {t("downloader.playlistLabel")}
                    </Flex>
                  </Text>
                )}
              </Flex>

              <Button type="submit" disabled={submitting || !url.trim()}>
                <Download size={15} />
                {submitting ? t("downloader.submitting") : t("downloader.submit")}
              </Button>
            </Flex>
          </Flex>
        </form>
      </Card>

      {/* Task Queue */}
      <Card size="3">
        <Flex direction="column" gap="3">
          <Text size="4" weight="bold">
            {t("downloader.queueTitle")}
          </Text>

          {tasks.length === 0 ? (
            <Text size="2" color="gray">
              {t("downloader.emptyQueue")}
            </Text>
          ) : (
            <Flex direction="column" gap="3">
              {tasks.map((task) => {
                const isActive =
                  task.status === "queued" ||
                  task.status === "downloading" ||
                  task.status === "uploading";
                return (
                  <div
                    key={task.id}
                    className="p-3 rounded-md border flex flex-col gap-2"
                  >
                    <Flex justify="between" align="start" gap="2" wrap="wrap">
                      <Flex direction="column" gap="1" style={{ minWidth: 0, flex: 1 }}>
                        <Flex align="center" gap="2" wrap="wrap">
                          <Badge color={statusColor(task.status)}>
                            {t(`downloader.status.${task.status}`)}
                          </Badge>
                          <Badge variant="soft">{task.mode}</Badge>
                          <Badge variant="surface" color="gray">
                            {task.remote_name}:{task.remote_dir}
                          </Badge>
                          {task.file_size && (
                            <Badge variant="surface" color="gray">
                              {task.file_size}
                            </Badge>
                          )}
                        </Flex>
                        <Text size="2" weight="bold" className="truncate">
                          {task.filename || task.url}
                        </Text>
                        <Text size="1" color="gray" className="truncate">
                          {task.url}
                        </Text>
                      </Flex>

                      <Flex gap="2">
                        {isActive && (
                          <Button
                            size="1"
                            variant="soft"
                            color="amber"
                            onClick={() => void handleCancel(task.id)}
                          >
                            <XCircle size={14} />
                            {t("downloader.cancelTask")}
                          </Button>
                        )}
                        {!isActive && (
                          <Button
                            size="1"
                            variant="soft"
                            color="red"
                            onClick={() => void handleDelete(task.id)}
                          >
                            <Trash2 size={14} />
                            {t("downloader.deleteTask")}
                          </Button>
                        )}
                      </Flex>
                    </Flex>

                    <Grid columns={{ initial: "1", sm: "2" }} gap="3">
                      <div>
                        <Flex justify="between" mb="1">
                          <Text size="1" color="gray">
                            {t("downloader.dlStage")}
                          </Text>
                          <Text size="1">
                            {task.dl_progress.toFixed(1)}%
                            {task.dl_speed ? ` · ${task.dl_speed}` : ""}
                          </Text>
                        </Flex>
                        <Progress value={task.dl_progress} />
                      </div>

                      <div>
                        <Flex justify="between" mb="1">
                          <Text size="1" color="gray">
                            {t("downloader.ulStage")}
                          </Text>
                          <Text size="1">
                            {task.ul_progress.toFixed(1)}%
                            {task.ul_speed ? ` · ${task.ul_speed}` : ""}
                          </Text>
                        </Flex>
                        <Progress value={task.ul_progress} color="indigo" />
                      </div>
                    </Grid>

                    {task.error_msg && (
                      <Text size="1" color="red">
                        {task.error_msg}
                      </Text>
                    )}
                  </div>
                );
              })}
            </Flex>
          )}
        </Flex>
      </Card>

      {/* Settings Dialog */}
      <Dialog.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
        <Dialog.Content maxWidth="620px">
          <Dialog.Title>{t("downloader.settingsTitle")}</Dialog.Title>
          <Tabs.Root defaultValue="rclone">
            <Tabs.List>
              <Tabs.Trigger value="rclone">
                {t("downloader.tabRclone")}
              </Tabs.Trigger>
              <Tabs.Trigger value="cookies">
                {t("downloader.tabCookies")}
              </Tabs.Trigger>
              <Tabs.Trigger value="tools">
                {t("downloader.tabTools")}
              </Tabs.Trigger>
            </Tabs.List>

            <Tabs.Content value="rclone">
              <Flex direction="column" gap="3" mt="3">
                <Text size="2" color="gray">
                  {t("downloader.rcloneGuide")}
                </Text>
                <TextArea
                  rows={8}
                  value={rcloneConf}
                  onChange={(e) => setRcloneConf(e.target.value)}
                  placeholder={t("downloader.rclonePlaceholder")}
                  style={{ fontFamily: "monospace" }}
                />
                <Flex justify="between" wrap="wrap" gap="2">
                  <Button
                    color="red"
                    variant="soft"
                    onClick={handleClearRclone}
                    disabled={savingRclone || !status?.rclone_configured}
                  >
                    {t("downloader.clearRclone")}
                  </Button>
                  <Button
                    onClick={handleSaveRclone}
                    disabled={savingRclone || !rcloneConf.trim()}
                  >
                    {t("downloader.saveRclone")}
                  </Button>
                </Flex>
              </Flex>
            </Tabs.Content>

            <Tabs.Content value="cookies">
              <Flex direction="column" gap="3" mt="3">
                <Text size="2" color="gray">
                  {t("downloader.cookiesGuide")}
                </Text>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void file.text().then((txt) => setCookiesTxt(txt));
                  }}
                />
                <TextArea
                  rows={8}
                  value={cookiesTxt}
                  onChange={(e) => setCookiesTxt(e.target.value)}
                  placeholder={t("downloader.cookiesPlaceholder")}
                  style={{ fontFamily: "monospace" }}
                />
                <Flex justify="between" wrap="wrap" gap="2">
                  <Flex gap="2">
                    <Button
                      variant="soft"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {t("downloader.uploadCookiesFile")}
                    </Button>
                    <Button
                      color="red"
                      variant="soft"
                      onClick={handleClearCookies}
                      disabled={savingCookies || !status?.cookies_configured}
                    >
                      {t("downloader.clearCookies")}
                    </Button>
                  </Flex>
                  <Button
                    onClick={handleSaveCookies}
                    disabled={savingCookies || !cookiesTxt.trim()}
                  >
                    {t("downloader.saveCookies")}
                  </Button>
                </Flex>
              </Flex>
            </Tabs.Content>

            <Tabs.Content value="tools">
              <Flex direction="column" gap="3" mt="3">
                <Grid columns="2" gap="2">
                  <Text size="2" color="gray">
                    yt-dlp: <strong>{status?.ytdlp_version || "—"}</strong>
                  </Text>
                  <Text size="2" color="gray">
                    Deno: <strong>{status?.deno_version || "—"}</strong>
                  </Text>
                  <Text size="2" color="gray">
                    ffmpeg: <strong>{status?.ffmpeg_version || "—"}</strong>
                  </Text>
                  <Text size="2" color="gray">
                    aria2c: <strong>{status?.aria2_version || "—"}</strong>
                  </Text>
                  <Text size="2" color="gray">
                    rclone: <strong>{status?.rclone_version || "—"}</strong>
                  </Text>
                </Grid>
                <Separator size="4" />
                <Flex justify="end">
                  <Button
                    onClick={handleUpdateYtdlp}
                    disabled={updatingYtdlp}
                  >
                    <RefreshCw
                      size={15}
                      className={updatingYtdlp ? "animate-spin" : ""}
                    />
                    {updatingYtdlp
                      ? t("downloader.updatingYtdlp")
                      : t("downloader.updateYtdlp")}
                  </Button>
                </Flex>
              </Flex>
            </Tabs.Content>
          </Tabs.Root>
        </Dialog.Content>
      </Dialog.Root>
    </div>
  );
}
