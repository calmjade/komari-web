import React from "react";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  AlertDialog,
  Badge,
  Button,
  Callout,
  Card,
  Flex,
  Grid,
  IconButton,
  Progress,
  Separator,
  Text,
  TextField,
} from "@radix-ui/themes";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Plane,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldAlert,
} from "lucide-react";
import PageHeader from "@/components/PageHeader";
import { api, errorMessage } from "@/lib/http";

interface TrafficStats {
  available: boolean;
  interface: string;
  month_rx_bytes: number;
  month_tx_bytes: number;
  month_total_bytes: number;
  day_rx_bytes: number;
  day_tx_bytes: number;
  day_total_bytes: number;
  updated_at: string;
  expire_unix: number;
}

interface NodeSummary {
  name: string;
  type: string;
  port: number;
}

interface SubscriptionData {
  sub_url: string;
  clash_import_url: string;
  quota_gb: number;
  quota_bytes: number;
  token_updated_at: string;
  reset_count: number;
  traffic: TrafficStats;
  nodes: NodeSummary[];
  template_ready: boolean;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KiB", "MiB", "GiB", "TiB"];
  let idx = 0;
  let val = bytes;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val >= 100 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

function maskSubUrl(raw: string): string {
  const idx = raw.lastIndexOf("/sub/");
  if (idx === -1) return "••••••••";
  const prefix = raw.slice(0, idx + 5);
  const token = raw.slice(idx + 5);
  if (token.length <= 8) return `${prefix}••••••••`;
  return `${prefix}${token.slice(0, 4)}••••••••••••${token.slice(-4)}`;
}

export default function SubscriptionPage() {
  const { t } = useTranslation();
  const [data, setData] = React.useState<SubscriptionData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [showUrl, setShowUrl] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const [quotaInput, setQuotaInput] = React.useState("");
  const [savingQuota, setSavingQuota] = React.useState(false);
  const [resetDialogOpen, setResetDialogOpen] = React.useState(false);
  const [resetting, setResetting] = React.useState(false);

  const loadData = React.useCallback(async (isRefresh = false) => {
    if (isRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const res = await api.getData<SubscriptionData>("/api/admin/subscription");
      setData(res);
      setQuotaInput(String(res.quota_gb));
    } catch (err) {
      toast.error(errorMessage(err, "Failed to load subscription"));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const copySubscriptionUrl = async () => {
    if (!data?.sub_url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(data.sub_url);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = data.sub_url;
        textarea.style.position = "fixed";
        textarea.style.opacity = "0";
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      toast.success(t("subscription.copied"));
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error(t("subscription.copyFailed"));
    }
  };

  const handleSaveQuota = async () => {
    const parsed = Number(quotaInput.trim());
    if (!Number.isInteger(parsed) || parsed < 10 || parsed > 102400) {
      toast.error(t("subscription.quotaInvalid"));
      return;
    }
    setSavingQuota(true);
    try {
      const res = await api.postData<SubscriptionData>("/api/admin/subscription/quota", {
        quota_gb: parsed,
      });
      setData(res);
      setQuotaInput(String(res.quota_gb));
      toast.success(t("subscription.quotaSaved"));
    } catch (err) {
      toast.error(errorMessage(err, t("subscription.quotaInvalid")));
    } finally {
      setSavingQuota(false);
    }
  };

  const handleResetToken = async () => {
    setResetting(true);
    try {
      const res = await api.postData<SubscriptionData>("/api/admin/subscription/reset");
      setData(res);
      setResetDialogOpen(false);
      setShowUrl(true);
      toast.success(t("subscription.resetSuccess"));
    } catch (err) {
      toast.error(errorMessage(err, "Reset failed"));
    } finally {
      setResetting(false);
    }
  };

  const usedBytes = data?.traffic.month_total_bytes ?? 0;
  const quotaBytes = data?.quota_bytes ?? 0;
  const remainingBytes = Math.max(0, quotaBytes - usedBytes);
  const usedPercent =
    quotaBytes > 0 ? Math.min(100, Number(((usedBytes / quotaBytes) * 100).toFixed(2))) : 0;

  return (
    <div className="km-page km-page-admin-subscription flex flex-col gap-km-block">
      <PageHeader
        title={t("subscription.title")}
        description={t("subscription.subtitle")}
        actions={
          <Button
            variant="soft"
            onClick={() => void loadData(true)}
            disabled={loading || refreshing}
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin" : ""} />
            {t("subscription.refresh")}
          </Button>
        }
      />

      {data && !data.template_ready && (
        <Callout.Root color="amber">
          <Callout.Icon>
            <AlertTriangle size={16} />
          </Callout.Icon>
          <Callout.Text>{t("subscription.templateMissing")}</Callout.Text>
        </Callout.Root>
      )}

      <Grid columns={{ initial: "1", md: "2" }} gap="4">
        <Card size="3">
          <Flex direction="column" gap="3">
            <Flex justify="between" align="center">
              <Text size="4" weight="bold">
                {t("subscription.trafficTitle")}
              </Text>
              <Badge color={usedPercent >= 90 ? "red" : usedPercent >= 70 ? "amber" : "indigo"}>
                {usedPercent}%
              </Badge>
            </Flex>
            <Text size="2" color="gray">
              {t("subscription.trafficNote")}
            </Text>

            <Progress value={usedPercent} size="3" />

            <Flex justify="between" wrap="wrap" gap="2">
              <Text size="2">
                {t("subscription.used")}: <strong>{formatBytes(usedBytes)}</strong>
              </Text>
              <Text size="2">
                {t("subscription.remaining")}: <strong>{formatBytes(remainingBytes)}</strong>
              </Text>
              <Text size="2">
                {t("subscription.quota")}: <strong>{formatBytes(quotaBytes)}</strong>
              </Text>
            </Flex>

            <Separator size="4" />

            <Grid columns="2" gap="3">
              <div>
                <Text size="1" color="gray" as="div">
                  {t("subscription.upload")}
                </Text>
                <Text size="3" weight="medium">
                  {formatBytes(data?.traffic.month_tx_bytes ?? 0)}
                </Text>
              </div>
              <div>
                <Text size="1" color="gray" as="div">
                  {t("subscription.download")}
                </Text>
                <Text size="3" weight="medium">
                  {formatBytes(data?.traffic.month_rx_bytes ?? 0)}
                </Text>
              </div>
              <div>
                <Text size="1" color="gray" as="div">
                  {t("subscription.today")}
                </Text>
                <Text size="3" weight="medium">
                  {formatBytes(data?.traffic.day_total_bytes ?? 0)}
                </Text>
              </div>
              <div>
                <Text size="1" color="gray" as="div">
                  {t("subscription.lastSync")}
                </Text>
                <Text size="2" weight="medium">
                  {data?.traffic.updated_at || "—"}
                </Text>
              </div>
            </Grid>

            <Separator size="4" />

            <Flex gap="2" align="center">
              <TextField.Root
                type="number"
                min={10}
                max={102400}
                value={quotaInput}
                onChange={(e) => setQuotaInput(e.target.value)}
                placeholder={t("subscription.quotaPlaceholder")}
                style={{ maxWidth: 180 }}
              />
              <Button variant="soft" onClick={handleSaveQuota} disabled={savingQuota || loading}>
                {t("subscription.saveQuota")}
              </Button>
            </Flex>
          </Flex>
        </Card>

        <Card size="3">
          <Flex direction="column" gap="3">
            <Flex align="center" gap="2">
              <Plane size={18} />
              <Text size="4" weight="bold">
                {t("subscription.linkTitle")}
              </Text>
            </Flex>
            <Text size="2" color="gray">
              {t("subscription.linkNote")}
            </Text>

            <Flex gap="2" align="center">
              <TextField.Root
                readOnly
                value={
                  data?.sub_url
                    ? showUrl
                      ? data.sub_url
                      : maskSubUrl(data.sub_url)
                    : loading
                      ? "Loading..."
                      : ""
                }
                style={{ flex: 1, fontFamily: "monospace" }}
              />
              <IconButton
                variant="soft"
                onClick={() => setShowUrl((prev) => !prev)}
                title={showUrl ? t("subscription.hideLink") : t("subscription.showLink")}
                aria-label={showUrl ? t("subscription.hideLink") : t("subscription.showLink")}
              >
                {showUrl ? <EyeOff size={16} /> : <Eye size={16} />}
              </IconButton>
            </Flex>

            <Flex gap="2" wrap="wrap">
              <Button onClick={copySubscriptionUrl} disabled={!data?.sub_url}>
                {copied ? <Check size={15} /> : <Copy size={15} />}
                {t("subscription.copyLink")}
              </Button>
              <Button
                variant="soft"
                asChild
                disabled={!data?.clash_import_url}
              >
                <a href={data?.clash_import_url || "#"}>
                  <Download size={15} />
                  {t("subscription.importClash")}
                </a>
              </Button>
            </Flex>

            <Separator size="4" />

            <Flex direction="column" gap="2">
              <Text size="3" weight="bold">
                {t("subscription.nodesTitle")}
              </Text>
              {data?.nodes && data.nodes.length > 0 ? (
                <Flex direction="column" gap="2">
                  {data.nodes.map((node) => (
                    <Flex
                      key={node.name}
                      justify="between"
                      align="center"
                      className="p-2 rounded-md border"
                    >
                      <Flex align="center" gap="2">
                        <Server size={15} />
                        <Text size="2" weight="medium">
                          {node.name}
                        </Text>
                      </Flex>
                      <Flex gap="2" align="center">
                        <Badge variant="soft">{node.type.toUpperCase()}</Badge>
                        <Badge color="gray" variant="surface">
                          :{node.port}
                        </Badge>
                      </Flex>
                    </Flex>
                  ))}
                </Flex>
              ) : (
                <Text size="2" color="gray">
                  {t("subscription.nodesEmpty")}
                </Text>
              )}
            </Flex>
          </Flex>
        </Card>
      </Grid>

      <Card size="3">
        <Flex justify="between" align="center" wrap="wrap" gap="4">
          <Flex direction="column" gap="1" style={{ maxWidth: 680 }}>
            <Flex align="center" gap="2">
              <ShieldAlert size={18} color="var(--red-9)" />
              <Text size="4" weight="bold">
                {t("subscription.securityTitle")}
              </Text>
            </Flex>
            <Text size="2" color="gray">
              {t("subscription.securityDesc")}
            </Text>
            <Flex gap="4" wrap="wrap" mt="1">
              <Text size="2" color="gray">
                {t("subscription.lastReset")}: <strong>{data?.token_updated_at || "—"}</strong>
              </Text>
              <Text size="2" color="gray">
                {t("subscription.resetCount")}: <strong>{data?.reset_count ?? 0}</strong>
              </Text>
            </Flex>
          </Flex>

          <AlertDialog.Root open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
            <AlertDialog.Trigger>
              <Button color="red" variant="soft" disabled={loading || !data}>
                <RotateCcw size={15} />
                {t("subscription.resetBtn")}
              </Button>
            </AlertDialog.Trigger>
            <AlertDialog.Content maxWidth="450px">
              <AlertDialog.Title>{t("subscription.resetConfirmTitle")}</AlertDialog.Title>
              <AlertDialog.Description size="2">
                {t("subscription.resetConfirmDesc")}
              </AlertDialog.Description>
              <Flex gap="3" mt="4" justify="end">
                <AlertDialog.Cancel>
                  <Button variant="soft" color="gray" disabled={resetting}>
                    {t("subscription.cancel")}
                  </Button>
                </AlertDialog.Cancel>
                <Button color="red" onClick={handleResetToken} disabled={resetting}>
                  {t("subscription.resetConfirmAction")}
                </Button>
              </Flex>
            </AlertDialog.Content>
          </AlertDialog.Root>
        </Flex>
      </Card>
    </div>
  );
}
