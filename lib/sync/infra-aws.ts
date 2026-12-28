/**
 * Reads backups, server patches and cost from AWS. READ-ONLY (Describe* / Get* calls). SERVER-ONLY.
 * Each part is read on its own: one that fails is reported in `problems` and stays unknown.
 */
import { CostExplorerClient, GetCostAndUsageCommand } from "@aws-sdk/client-cost-explorer";
import { EC2Client, paginateDescribeInstances, paginateDescribeSnapshots } from "@aws-sdk/client-ec2";
import { RDSClient, paginateDescribeDBClusters, paginateDescribeDBInstances } from "@aws-sdk/client-rds";
import { SSMClient, DescribeInstancePatchStatesCommand } from "@aws-sdk/client-ssm";
import { TAG, type AwsResource, type AwsSettings, type CostLine } from "./infra-rules";

type Credentials = { accessKeyId: string; secretAccessKey: string };
type Tags = { Key?: string; Value?: string }[] | undefined;

const tagOf = (tags: Tags, key: string) => tags?.find((t) => t.Key?.toLowerCase() === key.toLowerCase())?.Value?.trim() || null;
const chunk = <T>(xs: T[], n: number): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/** A short reason, never the request itself. */
function reason(err: unknown): string {
  const e = err as { name?: string; message?: string };
  if (/AccessDenied|UnauthorizedOperation/i.test(e.name ?? "")) return "the key has no permission for it";
  if (/AuthFailure|InvalidClientTokenId|UnrecognizedClient|SignatureDoesNotMatch|InvalidAccessKeyId/i.test(e.name ?? "")) return "AWS refused the key";
  return String(e.message ?? e.name ?? "failed").slice(0, 200);
}

export interface AwsReading {
  resources: AwsResource[];
  problems: string[];
}

export async function readResources(credentials: Credentials, regions: string[]): Promise<AwsReading> {
  const problems: string[] = [];
  const parts = await Promise.all(regions.map((region) => readRegion(credentials, region, problems)));
  return { resources: parts.flat(), problems };
}

async function readRegion(credentials: Credentials, region: string, problems: string[]): Promise<AwsResource[]> {
  const cfg = { region, credentials, maxAttempts: 3 };
  const attempt = async <T>(what: string, run: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await run();
    } catch (err) {
      problems.push(`${what} (${region}): ${reason(err)}`);
      return undefined;
    }
  };

  const servers = async (): Promise<AwsResource[]> => {
    const ec2 = new EC2Client(cfg);
    const list = await attempt("EC2 servers", async () => {
      const out: { id: string; name: string; tag: string | null; volumes: string[] }[] = [];
      const pages = paginateDescribeInstances({ client: ec2 }, { Filters: [{ Name: "instance-state-name", Values: ["running"] }] });
      for await (const page of pages) {
        for (const i of (page.Reservations ?? []).flatMap((r) => r.Instances ?? [])) {
          if (!i.InstanceId) continue;
          out.push({
            id: i.InstanceId,
            name: tagOf(i.Tags, "Name") ?? i.InstanceId,
            tag: tagOf(i.Tags, TAG),
            volumes: (i.BlockDeviceMappings ?? []).map((b) => b.Ebs?.VolumeId).filter((v): v is string => !!v),
          });
        }
      }
      return out;
    });
    if (!list?.length) return [];

    // AWS Backup and lifecycle policies both leave ordinary EBS snapshots
    const newest = await attempt("Backups of servers", async () => {
      const at = new Map<string, Date>();
      for (const ids of chunk([...new Set(list.flatMap((s) => s.volumes))], 100)) {
        const pages = paginateDescribeSnapshots(
          { client: ec2 },
          { OwnerIds: ["self"], Filters: [{ Name: "volume-id", Values: ids }, { Name: "status", Values: ["completed"] }] },
        );
        for await (const page of pages) {
          for (const s of page.Snapshots ?? []) {
            if (s.VolumeId && s.StartTime && s.StartTime > (at.get(s.VolumeId) ?? new Date(0))) at.set(s.VolumeId, s.StartTime);
          }
        }
      }
      return at;
    });

    const patches = await attempt("Server patches", async () => {
      const ssm = new SSMClient(cfg);
      const out = new Map<string, number>();
      for (const ids of chunk(list.map((s) => s.id), 50)) {
        let NextToken: string | undefined;
        do {
          const r = await ssm.send(new DescribeInstancePatchStatesCommand({ InstanceIds: ids, NextToken }));
          for (const p of r.InstancePatchStates ?? []) {
            // a scan over 35 days old says nothing about this month
            if (!p.InstanceId || !p.OperationEndTime || Date.now() - p.OperationEndTime.getTime() > 35 * 86_400_000) continue;
            out.set(p.InstanceId, (p.CriticalNonCompliantCount ?? 0) + (p.SecurityNonCompliantCount ?? 0));
          }
          NextToken = r.NextToken || undefined;
        } while (NextToken);
      }
      return out;
    });

    return list.map((s) => {
      const times = s.volumes.map((v) => newest?.get(v) ?? null);
      const backupAt = !newest || !times.length ? undefined : times.some((t) => !t) ? null : new Date(Math.min(...times.map((t) => t!.getTime())));
      return { kind: "server", id: s.id, name: s.name, tag: s.tag, backupAt, missingPatches: patches?.get(s.id) } satisfies AwsResource;
    });
  };

  const databases = async (): Promise<AwsResource[]> => {
    const rds = new RDSClient(cfg);
    const out: AwsResource[] = [];
    // LatestRestorableTime moves with the automated backups
    await attempt("RDS databases", async () => {
      for await (const page of paginateDescribeDBInstances({ client: rds }, {})) {
        for (const d of page.DBInstances ?? []) {
          if (!d.DBInstanceIdentifier || d.DBClusterIdentifier || d.ReadReplicaSourceDBInstanceIdentifier) continue;
          out.push({ kind: "database", id: d.DBInstanceIdentifier, name: d.DBInstanceIdentifier, tag: tagOf(d.TagList, TAG), backupAt: d.LatestRestorableTime ?? null, missingPatches: undefined });
        }
      }
    });
    await attempt("RDS clusters", async () => {
      for await (const page of paginateDescribeDBClusters({ client: rds }, {})) {
        for (const d of page.DBClusters ?? []) {
          if (!d.DBClusterIdentifier) continue;
          out.push({ kind: "database", id: d.DBClusterIdentifier, name: d.DBClusterIdentifier, tag: tagOf(d.TagList, TAG), backupAt: d.LatestRestorableTime ?? null, missingPatches: undefined });
        }
      }
    });
    return out;
  };

  return (await Promise.all([servers(), databases()])).flat();
}

/**
 * The cost of a month (so far) by Platform tag, in rupees, before credits and refunds.
 * AWS charges about US$0.01 per call, so this runs once a day.
 */
export async function readCosts(credentials: Credentials, settings: AwsSettings, month: string, now: Date): Promise<{ costs: CostLine[]; problems: string[] }> {
  const [y, m] = month.split("-").map(Number);
  const nextMonth = Date.UTC(y, m, 1);
  const tomorrow = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  const start = `${month}-01`;
  const end = new Date(Math.min(nextMonth, tomorrow)).toISOString().slice(0, 10);
  if (end <= start) return { costs: [], problems: [] }; // the month has only begun in India
  try {
    const ce = new CostExplorerClient({ region: "us-east-1", credentials, maxAttempts: 3 });
    const costs: CostLine[] = [];
    let NextPageToken: string | undefined;
    do {
      const r = await ce.send(
        new GetCostAndUsageCommand({
          TimePeriod: { Start: start, End: end },
          Granularity: "MONTHLY",
          Metrics: ["UnblendedCost"],
          GroupBy: [{ Type: "TAG", Key: TAG }],
          Filter: { Not: { Dimensions: { Key: "RECORD_TYPE", Values: ["Credit", "Refund"] } } },
          NextPageToken,
        }),
      );
      for (const g of (r.ResultsByTime ?? []).flatMap((t) => t.Groups ?? [])) {
        const cost = g.Metrics?.UnblendedCost;
        const amount = Number(cost?.Amount);
        if (!Number.isFinite(amount)) continue;
        const rate = cost?.Unit === "INR" ? 1 : cost?.Unit === "USD" ? settings.usd : null;
        if (rate === null) return { costs: [], problems: [`Cost: the bill is in ${cost?.Unit}. Enter the ₹ per US$ rate on the AWS connection.`] };
        costs.push({ tag: String(g.Keys?.[0] ?? "").replace(/^[^$]*\$/, "").trim(), rupees: amount * rate });
      }
      NextPageToken = r.NextPageToken;
    } while (NextPageToken);
    if (costs.length && costs.every((c) => !c.tag)) {
      return { costs, problems: [`Cost: nothing is tagged ${TAG} yet. Tag the resources, then switch the tag on under Billing → Cost allocation tags (it takes up to a day).`] };
    }
    return { costs, problems: [] };
  } catch (err) {
    return { costs: [], problems: [`Cost: ${reason(err)}`] };
  }
}
